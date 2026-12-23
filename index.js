const http = require('http');
const fs = require('fs');
const { Client, GatewayIntentBits, PermissionsBitField, EmbedBuilder, ChannelType, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require('discord.js');

// ==========================================
// ⚙️ APNI SETTINGS YAHAN DAALO (IDs)
// ==========================================
const CONFIG = {
  PREFIX: '!',
  MEMBER_ROLE_ID: '1584479295294939216',        // Jo role 30 din ke liye dena hai
  LOG_CHANNEL_ID: '1585289744487551107',        // Jahan payment logs save honge
  MC_CONSOLE_CHANNEL_ID: 'YAHAN_DISCORDSRV_CONSOLE_ID', // DiscordSRV console channel ID (optional)
  QR_IMAGE_URL: 'https://i.imgur.com/example.png',     // Apne UPI QR code ki image link
  SERVER_IP: 'play.dweepcraft.com',                    // Apne Minecraft server ka IP
  MEMBERSHIP_PRICE: '₹50 / 30 Days'
};

// ==========================================
// 🌐 RENDER 24/7 KEEP-ALIVE SERVER
// ==========================================
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DWEEPCRAFT Bot is Online 24/7!');
}).listen(process.env.PORT || 3000, () => {
  console.log('Keep-alive server running!');
});

// ==========================================
// 🤖 DISCORD CLIENT SETUP
// ==========================================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

const DATA_FILE = './memberships.json';
let memberships = {};

if (fs.existsSync(DATA_FILE)) {
  try {
    memberships = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    memberships = {};
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(memberships, null, 2));
}

client.once('ready', () => {
  console.log(`✅ Bot Online hai: ${client.user.tag}`);

  // Har 1 ghante mein check karega ki kisi ki 30-day membership khatam toh nahi hui
  setInterval(async () => {
    const now = Date.now();
    for (const userId in memberships) {
      const data = memberships[userId];
      if (now >= data.expiresAt) {
        try {
          const guild = client.guilds.cache.get(data.guildId);
          if (!guild) continue;

          // Discord Role remove karo
          const member = await guild.members.fetch(userId).catch(() => null);
          if (member && member.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
            await member.roles.remove(CONFIG.MEMBER_ROLE_ID);
          }

          // Minecraft se rank/whitelist hatane ka command (DiscordSRV ke liye)
          const mcChannel = guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
          if (mcChannel) {
            mcChannel.send(`lp user ${data.mcName} parent remove vip`);
          }

          // Log channel mein update bhejo
          const logChannel = guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
          if (logChannel) {
            logChannel.send(`⏳ **Membership Expired:** <@${userId}> (MC: \`${data.mcName}\`) ka 30-day plan khatam ho gaya aur role hata diya gaya.`);
          }

          delete memberships[userId];
          saveData();
        } catch (err) {
          console.error('Expiry check error:', err);
        }
      }
    }
  }, 60 * 60 * 1000); // 1 Hour
});

// ==========================================
// 💬 COMMAND HANDLER
// ==========================================
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith(CONFIG.PREFIX)) return;
  if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // 1. HELP COMMAND
  if (command === 'help') {
    const helpEmbed = new EmbedBuilder()
      .setColor('#00FF88')
      .setTitle('🛡️ DWEEPCRAFT Bot Commands')
      .addFields(
        { name: '👤 User Commands', value: '`!buy` ya `!ticket` - Membership kharidne ke liye ticket kholo\n`!check` - Apni membership ke bache hue din dekho\n`!ip` - Minecraft server IP dekho' },
        { name: '👑 Admin Commands', value: '`!approve @user <MC_Name> <Amount>` - Payment verify karke 30 din ka role do\n`!close` - Ticket channel delete karo' }
      )
      .setFooter({ text: 'DWEEPCRAFT Automated System' });

    return message.reply({ embeds: [helpEmbed] });
  }
// TICKET PANEL SETUP (!setup)
  if (command === 'setup') {
    const setupEmbed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('🎟️ DWEEPCRAFT Support & Membership Ticket')
      .setDescription(`Membership kharidne ya support ke liye neeche diye gaye button par click karein.\n\n**Price:** ${CONFIG.MEMBERSHIP_PRICE}`)
      .setFooter({ text: 'Button dabate hi aapka private ticket channel ban jayega' });

    const ticketButton = new ButtonBuilder()
      .setCustomId('open_ticket')
      .setLabel('Open Ticket')
      .setEmoji('🎟️')
      .setStyle(ButtonStyle.Success);

    const row = new ActionRowBuilder().addComponents(ticketButton);

    await message.channel.send({ embeds: [setupEmbed], components: [row] });
    return message.delete().catch(() => {});
  }
  // 2. SERVER IP COMMAND
  if (command === 'ip' || command === 'server') {
    return message.reply(`🎮 **DWEEPCRAFT Server IP:** \`${CONFIG.SERVER_IP}\``);
  }

  // 3. MEMBERSHIP TICKET & QR PAYMENT (!buy ya !ticket)
  if (command === 'buy' || command === 'ticket') {
    const channelName = `ticket-${message.author.username.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    
    const existing = message.guild.channels.cache.find(c => c.name === channelName);
    if (existing) {
      return message.reply(`❌ Tumhara ticket pehle se khula hai: ${existing}`);
    }

    try {
      const ticketChannel = await message.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          {
            id: message.guild.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: message.author.id,
            allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles]
          }
        ]
      });

      const qrEmbed = new EmbedBuilder()
        .setColor('#FFD700')
        .setTitle('💳 DWEEPCRAFT Membership Payment')
        .setDescription(`Hello ${message.author}!\n\n**Price:** ${CONFIG.MEMBERSHIP_PRICE}\n\n1. Neeche diye gaye QR Code par UPI payment karo.\n2. Payment ka **Screenshot** aur apna **Minecraft Username** yahan bhejo.\n3. Admin verify karte hi tumhe 30 din ka role mil jayega.`)
        .setImage(CONFIG.QR_IMAGE_URL)
        .setFooter({ text: 'Ticket band karne ke liye Admin !close likhega' });

      await ticketChannel.send({ content: `${message.author}`, embeds: [qrEmbed] });
      return message.reply(`✅ Tumhara payment ticket ban gaya hai: ${ticketChannel}`);
    } catch (err) {
      console.error(err);
      return message.reply('❌ Ticket banane mein dikkat aayi. Check karo ki bot ke paas **Manage Channels** permission hai.');
    }
  }

  // 4. PAYMENT APPROVE + 30-DAY ROLE + LOGGING (!approve @user MCName Amount)
  if (command === 'approve') {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return message.reply('❌ Ye command sirf Admins use kar sakte hain.');
    }

    const target = message.mentions.members.first();
    const mcName = args[1];
    const amount = args[2] || CONFIG.MEMBERSHIP_PRICE;

    if (!target || !mcName) {
      return message.reply('⚠️ Sahi format: `!approve @user MinecraftName Amount`\nExample: `!approve @Keshav Keshav_MC 99`');
    }

    try {
      // Discord Role do
      await target.roles.add(CONFIG.MEMBER_ROLE_ID);

      // 30 din ka time save karo
      const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
      memberships[target.id] = {
        guildId: message.guild.id,
        mcName: mcName,
        amount: amount,
        approvedBy: message.author.tag,
        expiresAt: expiresAt
      };
      saveData();

      // Minecraft Server par rank dene ke liye (DiscordSRV console channel)
      const mcChannel = message.guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
      if (mcChannel) {
        mcChannel.send(`lp user ${mcName} parent addtemp vip 30d`);
      }

      // Transaction Log bhejo
      const logChannel = message.guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
      if (logChannel) {
        const logEmbed = new EmbedBuilder()
          .setColor('#00FF00')
          .setTitle('🧾 New Membership Approved')
          .addFields(
            { name: 'Discord User', value: `${target} (${target.id})`, inline: true },
            { name: 'Minecraft IGN', value: `\`${mcName}\``, inline: true },
            { name: 'Amount', value: `₹${amount}`, inline: true },
            { name: 'Approved By', value: `${message.author}`, inline: true },
            { name: 'Expires On', value: `<t:${Math.floor(expiresAt / 1000)}:D>`, inline: true }
          )
          .setTimestamp();

        logChannel.send({ embeds: [logEmbed] });
      }

      return message.reply(`✅ **Payment Verified!** ${target} (MC: \`${mcName}\`) ko 30 din ka Membership role mil gaya hai aur transaction log ho gaya hai.`);
    } catch (err) {
      console.error(err);
      return message.reply('❌ Role dene mein error aaya. Check karo ki Bot ka role, Member role se **upar** ho aur Role ID sahi ho.');
    }
  }

  // 5. CHECK MEMBERSHIP STATUS (!check)
  if (command === 'check') {
    const target = message.mentions.members.first() || message.member;
    const data = memberships[target.id];

    if (!data) {
      return message.reply(`ℹ️ ${target.user.username} ke paas abhi koi active membership nahi hai.`);
    }

    const daysLeft = Math.ceil((data.expiresAt - Date.now()) / (1000 * 60 * 60 * 24));
    return message.reply(`📅 **Membership Active:**\n**Minecraft IGN:** \`${data.mcName}\`\n**Bache hue din:** ${daysLeft} din (<t:${Math.floor(data.expiresAt / 1000)}:R> expire hoga)`);
  }

  // 6. CLOSE TICKET (!close)
  if (command === 'close') {
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Ye command sirf ticket channel ke andar kaam karti hai.');
    }
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
      return message.reply('❌ Sirf Admins ticket close kar sakte hain.');
    }

    await message.reply('🔒 Ticket 3 seconds mein delete ho raha hai...');
    setTimeout(() => {
      message.channel.delete().catch(() => {});
    }, 3000);
  }
});
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;

  if (interaction.customId === 'open_ticket') {
    const channelName = `ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const existing = interaction.guild.channels.cache.find(c => c.name === channelName);

    if (existing) {
      return interaction.reply({ content: `❌ Tumhara ticket pehle se khula hai: ${existing}`, ephemeral: true });
    }

    try {
      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
          { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles] }
        ]
      });

      const qrEmbed = new EmbedBuilder()
        .setColor('#FFD700')
        .setTitle('💳 DWEEPCRAFT Membership Payment')
        .setDescription(`Hello ${interaction.user}!\n\n**Price:** ${CONFIG.MEMBERSHIP_PRICE}\n\n1. Neeche diye gaye QR Code par UPI payment karo.\n2. Payment ka **Screenshot** aur apna **Minecraft Username** yahan bhejo.\n3. Admin verify karte hi tumhe 30 din ka role mil jayega.`)
        .setImage(CONFIG.QR_IMAGE_URL)
        .setFooter({ text: 'Ticket band karne ke liye Admin !close likhega' });

      await ticketChannel.send({ content: `${interaction.user}`, embeds: [qrEmbed] });
      return interaction.reply({ content: `✅ Tumhara ticket ban gaya hai: ${ticketChannel}`, ephemeral: true });
    } catch (err) {
      console.error(err);
      return interaction.reply({ content: '❌ Ticket banane mein dikkat aayi. Bot ko **Manage Channels** permission do.', ephemeral: true });
    }
  }
});

client.login(process.env.TOKEN);
