const fs = require('fs');
const { Client, GatewayIntentBits, Partials, PermissionsBitField, ChannelType, EmbedBuilder, Events } = require('discord.js');

const config = require('./config.json');
const prefix = config.prefix || '.';
const modRoleId = config.modRoleId || null;
const requireModRoleOnly = !!config.requireModRoleOnly;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction]
});

client.once('ready', () => {
  console.log(`${client.user.tag} je online.`);
});

// provera permisija
function hasDiscordPerms(member) {
  return member.permissions.has(PermissionsBitField.Flags.BanMembers) ||
         member.permissions.has(PermissionsBitField.Flags.KickMembers) ||
         member.permissions.has(PermissionsBitField.Flags.ManageRoles) ||
         member.permissions.has(PermissionsBitField.Flags.ModerateMembers);
}

function hasModPerms(member) {
  if (requireModRoleOnly) {
    return modRoleId ? member.roles.cache.has(modRoleId) : false;
  }
  return modRoleId && member.roles.cache.has(modRoleId) ? true : hasDiscordPerms(member);
}

// kreiranje Muted role ako ne postoji
async function ensureMutedRole(guild) {
  let role = guild.roles.cache.find(r => r.name === 'Muted');
  if (role) return role;
  try {
    role = await guild.roles.create({ name: 'Muted', reason: 'Needed for mute command' });
    for (const [, channel] of guild.channels.cache) {
      try {
        await channel.permissionOverwrites.edit(role, {
          SendMessages: false,
          AddReactions: false,
          Speak: false,
        });
      } catch {}
    }
    return role;
  } catch (err) {
    console.error('Failed creating Muted role:', err);
    return null;
  }
}

// memorija za autorole
let autoroles = []; // { messageId, emoji, roleId }

// ----------------- WELCOME SYSTEM -----------------
const welcomeSettings = {
  channelId: "1432364737001295902", // ID kanala gde će poruka ići
  message: "Dobrodošli na Balkan Mods™\nPozdrav, @user Dobrodošli na naš server. Pročitajte pravila i uživajte u zajednici! Molimo vas da poštujete pravila servera i ponašate se primjereno. Ako imate pitanja ili trebate pomoć otvorite ticket!"
};

client.on('guildMemberAdd', async member => {
  try {
    const channel = member.guild.channels.cache.get(welcomeSettings.channelId);
    if (!channel) return console.log("Welcome kanal nije pronađen!");

    // Zamena @user u mention
    const welcomeMessage = welcomeSettings.message.replace("@user", `<@${member.id}>`);
    
    channel.send({ content: welcomeMessage });
  } catch (err) {
    console.error("Greška prilikom slanja welcome poruke:", err);
  }
});

// ----------------- KOMANDE -----------------
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith(prefix)) return;

  const args = message.content.slice(prefix.length).trim().split(/ +/);
  const cmd = args.shift().toLowerCase();

  if (!hasModPerms(message.member)) return message.reply('Nemate dozvolu za ovu komandu.');

  // ----------------- KICK -----------------
  if (cmd === 'kick') {
    const target = message.mentions.members.first();
    const reason = args.slice(1).join(' ') || 'Nema razloga';
    if (!target) return message.reply('Oznaci korisnika kojeg zelis kick-ovati: `.kick @user razlog`');
    if (!target.kickable) return message.reply('Ne mogu kick-ovati tog korisnika.');

    await target.kick(reason).catch(console.error);
    return message.reply(`Korisnik ${target} (${target.id}) je kick-ovan sa servera.\nRazlog: ${reason}`);
  }

  // ----------------- BAN -----------------
  if (cmd === 'ban') {
    const target = message.mentions.members.first();
    let deleteDays = 0;
    if (args[0] && !isNaN(parseInt(args[0], 10))) deleteDays = Math.min(parseInt(args.shift(), 10), 7);
    const reason = args.join(' ') || 'Nema razloga';
    if (!target) return message.reply('Oznaci korisnika kojeg zelis ban-ovati: `.ban @user [deleteDays] razlog`');
    if (!target.bannable) return message.reply('Ne mogu ban-ovati tog korisnika.');

    await target.ban({ days: deleteDays, reason }).catch(console.error);
    return message.reply(`Korisnik ${target} (${target.id}) je banovan sa Discorda.\nRazlog: ${reason}`);
  }

  // ----------------- UNBAN -----------------
  if (cmd === 'unban') {
    const id = args[0];
    if (!id) return message.reply('Navedi ID korisnika kojeg zelis unban-ovati: `.unban USER_ID`');
    const bans = await message.guild.bans.fetch();
    const found = bans.find(b => b.user.id === id || b.user.tag === id);
    if (!found) return message.reply('Taj korisnik nije banovan ili ID/tag nije tacan.');
    await message.guild.members.unban(found.user.id).catch(console.error);
    return message.reply(`Korisnik <@${found.user.id}> (${found.user.id}) je unban-ovan.`);
  }

  // ----------------- MUTE -----------------
  if (cmd === 'mute') {
    const target = message.mentions.members.first();
    if (!target) return message.reply('Oznaci korisnika kojeg zelis mute-ovati: `.mute @user [minutes] [razlog]`');

    let durationMin = parseInt(args[0], 10);
    if (isNaN(durationMin) || durationMin <= 0) durationMin = 10; // default 10 minuta
    const reason = args.slice(1).join(' ') || 'Nema razloga';

    try {
      await target.timeout(durationMin * 60 * 1000, `Muted by ${message.author.tag} | Razlog: ${reason}`);
      return message.reply(`Korisnik ${target} (${target.id}) je muted na ${durationMin} minuta.\nRazlog: ${reason}`);
    } catch {
      const role = await ensureMutedRole(message.guild);
      await target.roles.add(role, `Muted by ${message.author.tag} | Razlog: ${reason}`).catch(console.error);
      return message.reply(`Korisnik ${target} (${target.id}) je muted (role) na ${durationMin} minuta.\nRazlog: ${reason}`);
    }
  }

  // ----------------- UNMUTE -----------------
  if (cmd === 'unmute') {
    const target = message.mentions.members.first();
    if (!target) return message.reply('Oznaci korisnika kojeg zelis unmute-ovati: `.unmute @user`');
    await target.timeout(null, `Unmuted by ${message.author.tag}`).catch(() => null);
    const role = message.guild.roles.cache.find(r => r.name === 'Muted');
    if (role && target.roles.cache.has(role.id)) await target.roles.remove(role, `Unmuted by ${message.author.tag}`).catch(console.error);
    return message.reply(`Korisnik ${target} (${target.id}) je unmuted.`);
  }

  // ----------------- MULTI-AUTOROLE -----------------
  if (cmd === 'autorole') {
    const channel = message.mentions.channels.first();
    if (!channel) return message.reply('Oznaci kanal: `.autorole #kanal emoji1 @role1 emoji2 @role2 ...`');

    const roles = Array.from(message.mentions.roles.values());
    if (roles.length === 0) return message.reply('Morate oznaciti barem jedan role.');

    args.shift(); // ukloni kanal
    let emojiRolePairs = [];
    let roleIndex = 0;

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg.startsWith('<@&')) continue;
      const emoji = arg;
      const role = roles[roleIndex++];
      if (!role) break;
      emojiRolePairs.push({ emoji, role });
    }

    if (emojiRolePairs.length === 0) return message.reply('Morate uneti bar jedan par emoji + role.');

    const embed = new EmbedBuilder()
      .setTitle('🎮 Uzmi svoj rol!')
      .setColor('Blue');

    for (const pair of emojiRolePairs) {
      embed.addFields({ name: pair.emoji, value: `<@&${pair.role.id}>`, inline: true });
    }

    const msg = await channel.send({ embeds: [embed] });

    for (const pair of emojiRolePairs) {
      await msg.react(pair.emoji);
      autoroles.push({
        messageId: msg.id,
        emoji: pair.emoji,
        roleId: pair.role.id
      });
    }

    return message.reply('Autorole postavljen!');
  }
});

// reakcije za autorole
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) await reaction.fetch();

  const data = autoroles.find(r => r.messageId === reaction.message.id && r.emoji === reaction.emoji.name);
  if (!data) return;

  const member = reaction.message.guild.members.cache.get(user.id);
  if (!member) return;

  await member.roles.add(data.roleId).catch(console.error);
});

client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) await reaction.fetch();

  const data = autoroles.find(r => r.messageId === reaction.message.id && r.emoji === reaction.emoji.name);
  if (!data) return;

  const member = reaction.message.guild.members.cache.get(user.id);
  if (!member) return;

  await member.roles.remove(data.roleId).catch(console.error);
});

// LOGIN - koristimo environment variable
client.login(process.env.TOKEN);
